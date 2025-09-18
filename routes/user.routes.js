const express = require('express');
const router = express.Router();
const User = require('../models/User');
const bcrypt = require("bcryptjs");

// Роут для получения всех пользователей с пагинацией и сортировкой
router.get('/users', async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 100;
  const sortByDate = req.query.sortByDate || 'latest'; // Сортировка по дате
  const searchQuery = req.query.search || ''; // Поисковый запрос
  const sortByActivity = req.query.sortByActivity === 'true'; // Сортировка по активности
  const filterByRole = req.query.filterByRole || ''; // Получение роли для фильтрации

  try {
    const startIndex = (page - 1) * limit;

    let query = {}; // Пустой объект запроса для фильтрации

    // Добавляем поисковый запрос в запрос, если он есть
    if (searchQuery) {
      const parsedQuery = parseInt(searchQuery);
      if (!isNaN(parsedQuery)) {
        query.phone = parsedQuery;
      } else {
        query.$or = [
          { name: { $regex: new RegExp(searchQuery, 'i') } },
          { surname: { $regex: new RegExp(searchQuery, 'i') } }
        ];
      }
    }

    let sortOptions = {};

    // Устанавливаем опции сортировки по дате
    if (sortByDate === 'latest') {
      sortOptions.createdAt = 'desc'; // Сортировка по последней дате создания
    } else if (sortByDate === 'oldest') {
      sortOptions.createdAt = 'asc'; // Сортировка по первой дате создания
    }

    if (filterByRole) {
      query.role = filterByRole; // Фильтрация по роли
    }

    const users = await User.find(query)
      .sort(sortOptions) // Применяем опции сортировки
      .limit(limit)
      .skip(startIndex)
      .lean(); // Используем lean() для получения простых JavaScript объектов

    const usersWithCounts = users.map(user => ({
      ...user,
      bookmarkCount: (user.bookmarks || []).length,
      archiveCount: (user.archive || []).length,
      totalActivity: (user.bookmarks || []).length + (user.archive || []).length
    }));

    // Сортируем пользователей по активности, если необходимо
    if (sortByActivity) {
      usersWithCounts.sort((a, b) => b.totalActivity - a.totalActivity);
    }

    const totalCount = await User.countDocuments(query);

    const response = {
      totalCount,
      currentPage: page,
      totalPages: Math.ceil(totalCount / limit),
      users: usersWithCounts
    };

    res.json(response);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка сервера' });
  }
});




// Маршрут для сброса пароля (не забудьте добавить проверку прав администратора, если это необходимо)
router.put('/reset-password/:id', async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 4 || newPassword.length > 20) {
      return res.status(400).json({ message: "Пароль должен содержать от 4 до 20 символов" });
    }
    
    const hashPassword = await bcrypt.hash(newPassword, 8);
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { password: hashPassword },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ message: "Пользователь не найден" });
    }

    return res.json({ message: "Пароль успешно обновлён" });
  } catch (error) {
    console.error("Ошибка при сбросе пароля:", error);
    return res.status(500).json({ message: "Server error" });
  }
});



router.put('/update/:id', async (req, res) => {
  try {
    const { newPassword, filial } = req.body;
    const updateData = {};

    if (newPassword) {
      if (!newPassword || newPassword.length < 4 || newPassword.length > 20) {
      return res.status(400).json({ message: "Пароль должен содержать от 4 до 20 символов" });
    }
    
    const hashPassword = await bcrypt.hash(newPassword, 8);
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { password: hashPassword },
      { new: true }
    );
    }

    if (filial) {
      // Находим филиал по ID
      const selectedFilial = await Filial.findById(filial);
      if (!selectedFilial) {
        return res.status(404).json({ message: "Филиал не найден" });
      }

      // Увеличиваем счетчик пользователей в филиале
      const newUserCount = (selectedFilial.userCount || 0) + 1;
      await Filial.findByIdAndUpdate(filial, { userCount: newUserCount });

      // Генерируем новый personalId
      const personalId = `${selectedFilial.filialId}${String(newUserCount).padStart(2, '0')}`;

      // Обновляем данные пользователя
      updateData.filial = filial; // ID филиала
      updateData.selectedFilial = selectedFilial.filialText; // Название филиала
      updateData.personalId = personalId;
    }

    // Обновляем пользователя
    const user = await User.findByIdAndUpdate(req.params.id, updateData, { new: true });

    if (!user) {
      return res.status(404).json({ message: "Пользователь не найден" });
    }

    return res.json({ message: "Данные успешно обновлены", user });
  } catch (error) {
    console.error("Ошибка при обновлении:", error);
    return res.status(500).json({ message: "Ошибка сервера" });
  }
});





// ✅ POST /api/user/:id/invoice — создать счёт
router.post('/:id/invoice', async (req, res) => {
  try {
    const { itemCount, totalWeight, totalAmount, date } = req.body;
    const newInvoice = {
      itemCount,
      totalWeight,
      totalAmount,
      date,
      status: 'pending',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const user = await User.findById(req.params.id);
    user.invoices.unshift(newInvoice); // Добавляем в начало
    await user.save();

    res.status(200).json({ message: 'Счёт успешно добавлен', invoice: newInvoice });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при создании счёта' });
  }
});

// ✅ PUT /api/user/:id/invoice/:invoiceId — редактировать счёт
router.put('/:id/invoice/:invoiceId', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const invoice = user.invoices.id(req.params.invoiceId);

    if (!invoice) return res.status(404).json({ message: 'Счёт не найден' });

    Object.assign(invoice, req.body);
    invoice.updatedAt = new Date();

    await user.save();

    res.status(200).json({ message: 'Счёт обновлён', invoice });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при обновлении счёта' });
  }
});

// ✅ DELETE /api/user/:id/invoice/:invoiceId — удалить счёт
router.delete('/:id/invoice/:invoiceId', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    user.invoices = user.invoices.filter(inv => inv._id.toString() !== req.params.invoiceId);

    await user.save();

    res.status(200).json({ message: 'Счёт удалён' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при удалении счёта' });
  }
});

// ✅ PUT /api/user/:id/invoice/:invoiceId/pay — отметить как оплаченный
router.put('/:id/invoice/:invoiceId/pay', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    const invoice = user.invoices.id(req.params.invoiceId);

    if (!invoice) return res.status(404).json({ message: 'Счёт не найден' });

    invoice.status = 'paid';
    invoice.updatedAt = new Date();

    await user.save();

    res.status(200).json({ message: 'Счёт отмечен как оплаченный' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при оплате счёта' });
  }
});




module.exports = router;
